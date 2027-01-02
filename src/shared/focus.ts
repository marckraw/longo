// A focus is one thing you have said you are working on, for a length of time
// you chose. One runs at a time. It is about you, not about a terminal: it can
// be linked to sessions or to none. These are its rules, kept pure so they can
// be tested without a clock, a window or a database.

import type { z } from 'zod';
import { groupNameKey } from './groups.ts';
import type {
  focusCategorySchema,
  focusInputSchema,
  focusLinkSchema,
  focusSchema,
  focusStateSchema,
} from './schemas.ts';

export type Focus = z.infer<typeof focusSchema>;
export type FocusLink = z.infer<typeof focusLinkSchema>;
export type FocusCategory = z.infer<typeof focusCategorySchema>;
export type FocusState = z.infer<typeof focusStateSchema>;
export type FocusInput = z.infer<typeof focusInputSchema>;

/** The lengths a focus can be started with, in minutes. */
export const FOCUS_LENGTHS = [15, 25, 45, 90] as const;
export type FocusLength = (typeof FOCUS_LENGTHS)[number];
/** The length offered before you have ever chosen one. */
export const USUAL_LENGTH: FocusLength = 45;
/** What "Add 10 minutes" adds. */
export const ADD_MINUTES = 10;

const MINUTE = 60_000;
/** With no focus for this long, the row turns to the needs-you colour and the app asks. */
export const ASK_AFTER_MS = 15 * MINUTE;
/** How long "Not now" puts the question off. */
export const SNOOZE_MS = 15 * MINUTE;
/** Over its time by this much or more, the app asks whether the extra time counts. */
export const ASK_OVER_MS = 5 * MINUTE;
/** The keys have to be still this long before the app opens a dialog by itself. */
export const KEYS_STILL_MS = 5000;
/** You are at the app while you have moved the pointer or pressed a key in it this recently. */
export const PRESENT_MS = 60_000;
/** A silence this long from the app's own clock means it was not running: quit, or asleep. */
export const AWAY_GAP_MS = 2 * MINUTE;

export const FOCUS_NAME_MAX = 120;
/** The longest line that can be typed into the name field, tags included. */
export const FOCUS_TYPED_MAX = 400;
export const TAG_MAX = 30;
export const TAGS_MAX = 8;
export const CATEGORY_NAME_MAX = 40;
/** The longest name of a linked session that is kept, and the most sessions one focus links. */
export const LINK_NAME_MAX = 200;
export const LINKS_MAX = 50;

/** The six colours a category can have. None of them means a session state. */
export const CATEGORY_COLOURS = ['violet', 'teal', 'pink', 'olive', 'copper', 'slate'] as const;
export type CategoryColour = (typeof CATEGORY_COLOURS)[number];

/** What was typed into the name field, taken apart. */
export interface ParsedName {
  name: string;
  tags: Array<string>;
}

// A tag starts with a letter, so that "#123", an issue's number, stays part of the name.
const TAG = /(^|\s)#(\p{L}[\p{L}\p{N}_-]*)/gu;

/**
 * Splits what was typed into the name field into the name and its tags. A tag
 * is a word that starts with # and a letter, anywhere in the line: "Review the
 * PR #review".
 */
export function parseFocusName(typed: string): ParsedName {
  const tags: Array<string> = [];
  const rest = typed.replaceAll(TAG, (_whole, lead: string, word: string) => {
    const tag = word.toLocaleLowerCase().slice(0, TAG_MAX);
    if (!tags.includes(tag)) {
      tags.push(tag);
    }
    return lead;
  });
  const name = rest.replaceAll(/\s+/g, ' ').trim().slice(0, FOCUS_NAME_MAX).trim();
  return { name, tags: tags.slice(0, TAGS_MAX) };
}

/** A name and its tags as one line, the way they are typed. */
export function writeFocusName(name: string, tags: ReadonlyArray<string>): string {
  return [name, ...tags.map((tag) => `#${tag}`)].join(' ');
}

type Timed = Pick<Focus, 'startedAt' | 'minutes' | 'frozenAt'>;

/** When the focus's time runs out. */
export function plannedEnd(focus: Pick<Focus, 'startedAt' | 'minutes'>): number {
  return focus.startedAt + focus.minutes * MINUTE;
}

/**
 * The time a running focus has reached. It is the clock's, unless the app was
 * away when the focus's time ran out: then counting stopped where the app left
 * off, or at the focus's end if that came later.
 */
export function focusClock(focus: Timed, now: number): number {
  if (focus.frozenAt === null) {
    return now;
  }
  return Math.max(focus.frozenAt, Math.min(now, plannedEnd(focus)));
}

export function remainingMs(focus: Timed, now: number): number {
  return Math.max(0, plannedEnd(focus) - focusClock(focus, now));
}

/** How far past its time the focus has run. */
export function overMs(focus: Timed, now: number): number {
  return Math.max(0, focusClock(focus, now) - plannedEnd(focus));
}

export function isOver(focus: Timed, now: number): boolean {
  return focusClock(focus, now) >= plannedEnd(focus);
}

/**
 * When a focus that is being ended now ends. With `countOver` the time past
 * its end is part of it; without, it ends at the length that was chosen.
 * Finished before its time, it ends now either way.
 */
export function endsAt(focus: Timed, now: number, countOver: boolean): number {
  const clock = focusClock(focus, now);
  return countOver ? clock : Math.min(clock, plannedEnd(focus));
}

/**
 * What a gap in the app's running does to the focus: if its time ran out while
 * the app was away, counting over stops where the app left off, so a night
 * away is not an eight-hour focus. Back before its end, nothing changes.
 */
export function afterAway(focus: Focus, awaySince: number, now: number): Focus {
  if (focus.frozenAt !== null || now < plannedEnd(focus)) {
    return focus;
  }
  return { ...focus, frozenAt: awaySince };
}

/** "25 min", "1 h", "5 h 40 min", "6 h 05 min": a length of time, to the minute. */
export function lengthWords(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / MINUTE));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) {
    return `${minutes} min`;
  }
  return rest === 0 ? `${hours} h` : `${hours} h ${String(rest).padStart(2, '0')} min`;
}

/** "15:10": a time of day, on a 24-hour clock. */
export function clockTime(at: number): string {
  const date = new Date(at);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export interface EndNotice {
  title: string;
  body: string;
}

/** What macOS is told when a focus's time runs out. */
export function endNoticeWords(focus: Pick<Focus, 'name' | 'minutes'>): EndNotice {
  return {
    title: `Time is up: ${focus.name}`,
    body: `${lengthWords(focus.minutes * MINUTE)} done. It keeps counting until you say what is next.`,
  };
}

export type StripState = 'none' | 'drifting' | 'focusing' | 'over';

/** What the row at the top of the sidebar says. */
export interface Strip {
  state: StripState;
  title: string;
  detail: string;
  /** How long is left, or how far over; '' with no focus */
  time: string;
  /** The part of the focus's time that is left, 0 to 1 */
  left: number;
}

export const STRIP_QUESTION = 'What are you focusing on?';

export function focusStrip(
  current: Focus | null,
  categoryName: string | null,
  now: number,
  withoutSince: number,
): Strip {
  if (current === null) {
    const without = Math.max(0, now - withoutSince);
    return {
      state: without >= ASK_AFTER_MS ? 'drifting' : 'none',
      title: STRIP_QUESTION,
      detail: without < MINUTE ? 'No focus set' : `No focus for ${lengthWords(without)}`,
      time: '',
      left: 0,
    };
  }
  if (isOver(current, now)) {
    const over = overMs(current, now);
    return {
      state: 'over',
      title: current.name,
      detail: current.frozenAt === null ? 'Time is up, still counting' : 'Time is up',
      time: over < MINUTE ? 'now' : `${lengthWords(Math.floor(over / MINUTE) * MINUTE)} over`,
      left: 0,
    };
  }
  const remaining = remainingMs(current, now);
  const end = clockTime(plannedEnd(current));
  return {
    state: 'focusing',
    title: current.name,
    detail: categoryName === null ? `Until ${end}` : `${categoryName} · until ${end}`,
    // Whole minutes, rounded up, so the last minute says "1 min" and not "0 min".
    time: `${Math.max(1, Math.ceil(remaining / MINUTE))} min`,
    left: Math.min(1, remaining / (current.minutes * MINUTE)),
  };
}

/** What the menu bar says while a focus runs. */
export interface MenuBarFocus {
  /** The name, cut short if it is long, and the time */
  title: string;
  /** The whole name, shown when the pointer rests on it */
  name: string;
  over: boolean;
  /** The part of the focus's time that is left, 0 to 1 */
  left: number;
}

/** The longest name the menu bar shows: there is little room beside a notch. */
const MENU_BAR_NAME_MAX = 24;

/** The focus as the menu bar says it, or null with none running: then it says nothing. */
export function menuBarFocus(current: Focus | null, now: number): MenuBarFocus | null {
  if (current === null) {
    return null;
  }
  const { state, time, left } = focusStrip(current, null, now, now);
  const letters = Array.from(new Intl.Segmenter().segment(current.name), (part) => part.segment);
  const short =
    letters.length <= MENU_BAR_NAME_MAX
      ? current.name
      : `${letters
          .slice(0, MENU_BAR_NAME_MAX - 1)
          .join('')
          .trimEnd()}…`;
  return { title: `${short} · ${time}`, name: current.name, over: state === 'over', left };
}

export interface AskInputs {
  now: number;
  current: Focus | null;
  /** Since when there has been no focus */
  withoutSince: number;
  /** "Not now" holds the question off until then */
  snoozedUntil: number;
  /** When a key was last pressed anywhere in the window */
  lastKeyAt: number;
  /** A dialog or a menu is open, or a name is being typed */
  busy: boolean;
  /** You are at the app: its window is in front and you have used it in the last minute */
  present: boolean;
  /** The setting: ask when there is no focus */
  asks: boolean;
}

/** Whether you are at the app: its window is in front, and you used it a moment ago. */
export function isPresent(now: number, lastActiveAt: number, inFront: boolean): boolean {
  return inFront && now - lastActiveAt < PRESENT_MS;
}

/**
 * Whether the app should open a dialog by itself right now, and which: 'over'
 * when the focus's time has run out, 'focus' when there has been none for a
 * while. Never while you are typing or in the middle of something else, and
 * never while you are away: a focus whose time ran out while you were in
 * another app keeps counting until you are back, so that you can say whether
 * that time was part of it.
 */
export function whatToAsk(inputs: AskInputs): 'focus' | 'over' | null {
  const { now, current } = inputs;
  if (
    inputs.busy ||
    !inputs.present ||
    now < inputs.snoozedUntil ||
    now - inputs.lastKeyAt < KEYS_STILL_MS
  ) {
    return null;
  }
  if (current !== null) {
    return isOver(current, now) ? 'over' : null;
  }
  return inputs.asks && now - inputs.withoutSince >= ASK_AFTER_MS ? 'focus' : null;
}

/** A focus that has ended, newest first. The log is kept in this order. */
export function newestFirst(log: ReadonlyArray<Focus>): Array<Focus> {
  return [...log].sort((a, b) => b.startedAt - a.startedAt);
}

export interface RecentFocus {
  name: string;
  tags: Array<string>;
  categoryId: string | null;
}

/** The last few different things you focused on, newest first. */
export function recentFocuses(log: ReadonlyArray<Focus>, most = 3): Array<RecentFocus> {
  const seen = new Set<string>();
  const recent: Array<RecentFocus> = [];
  for (const focus of newestFirst(log)) {
    const key = focus.name.toLocaleLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      recent.push({ name: focus.name, tags: focus.tags, categoryId: focus.categoryId });
    }
    if (recent.length === most) {
      break;
    }
  }
  return recent;
}

/** Every tag some focus has, the most used first. A tag exists for as long as a focus has it. */
export function knownTags(log: ReadonlyArray<Focus>): Array<string> {
  const counts = new Map<string, number>();
  for (const focus of log) {
    for (const tag of focus.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tag]) => tag);
}

/** The tag being typed at the end of the line, without its #, or null. */
function tagBeingTyped(typed: string): string | null {
  const last = /(?:^|\s)#((?:\p{L}[\p{L}\p{N}_-]*)?)$/u.exec(typed);
  return last === null ? null : (last[1] ?? '').toLocaleLowerCase();
}

/** The tags to offer while one is being typed: those that start the same and are not on the line yet. */
export function tagSuggestions(
  typed: string,
  known: ReadonlyArray<string>,
  most = 5,
): Array<string> {
  const started = tagBeingTyped(typed);
  if (started === null) {
    return [];
  }
  const already = new Set(parseFocusName(typed).tags);
  // The tag being typed is on the line too, but it is the one being completed.
  already.delete(started);
  return known
    .filter((tag) => tag.startsWith(started) && tag !== started && !already.has(tag))
    .slice(0, most);
}

/** The line with the tag being typed finished as `tag`. */
export function completeTag(typed: string, tag: string): string {
  return `${typed.replace(/#[\p{L}\p{N}_-]*$/u, '')}#${tag} `.slice(0, FOCUS_TYPED_MAX);
}

export interface StartingChoice {
  minutes: FocusLength;
  categoryId: string | null;
}

/** How the dialog starts: the length and category of the focus before. */
export function lastChoice(log: ReadonlyArray<Focus>, current: Focus | null): StartingChoice {
  const last = current ?? newestFirst(log)[0];
  if (last === undefined) {
    return { minutes: USUAL_LENGTH, categoryId: null };
  }
  const minutes = FOCUS_LENGTHS.find((length) => length === last.minutes) ?? USUAL_LENGTH;
  return { minutes, categoryId: last.categoryId };
}

/** How many focuses each category has. */
export function categoryCounts(log: ReadonlyArray<Focus>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const focus of log) {
    if (focus.categoryId !== null) {
      counts.set(focus.categoryId, (counts.get(focus.categoryId) ?? 0) + 1);
    }
  }
  return counts;
}

export type CategoryNameProblem = { kind: 'empty' } | { kind: 'taken'; by: string };
export type CategoryNameCheck =
  { ok: true; name: string } | { ok: false; problem: CategoryNameProblem };

/** Checks a name for a new category, or for the category `ownId` when renaming. */
export function checkCategoryName(
  name: string,
  categories: ReadonlyArray<FocusCategory>,
  ownId: string | null,
): CategoryNameCheck {
  const trimmed = name.replaceAll(/\s+/g, ' ').trim().slice(0, CATEGORY_NAME_MAX).trim();
  if (trimmed === '') {
    return { ok: false, problem: { kind: 'empty' } };
  }
  const key = groupNameKey(trimmed);
  const clash = categories.find(
    (category) => category.id !== ownId && groupNameKey(category.name) === key,
  );
  if (clash) {
    return { ok: false, problem: { kind: 'taken', by: clash.name } };
  }
  return { ok: true, name: trimmed };
}

export function describeCategoryNameProblem(problem: CategoryNameProblem): string {
  if (problem.kind === 'empty') {
    return 'Give the category a name.';
  }
  return `You already have a category called ${problem.by}. Pick another name.`;
}

/** The colour a new category starts with: the first one no category has yet. */
export function nextColour(categories: ReadonlyArray<FocusCategory>): CategoryColour {
  const used = new Set(categories.map((category) => category.colour));
  return (
    CATEGORY_COLOURS.find((colour) => !used.has(colour)) ??
    CATEGORY_COLOURS[categories.length % CATEGORY_COLOURS.length] ??
    'violet'
  );
}

/** A session as a focus can link to it: what it is called right now, and its group. */
export interface Linkable {
  sessionId: string;
  name: string;
  group: string | null;
}

/**
 * The links with the names their sessions have now. A session that has closed
 * keeps the name it had, so the log can still say which one it was.
 */
export function freshLinks(
  links: ReadonlyArray<FocusLink>,
  open: ReadonlyArray<Linkable>,
): Array<FocusLink> {
  return links
    .slice(0, LINKS_MAX)
    .map((link) => open.find((session) => session.sessionId === link.sessionId) ?? link)
    .map((link) => ({
      sessionId: link.sessionId,
      // A terminal's title can be any length; what is kept of it is not.
      name: link.name.slice(0, LINK_NAME_MAX),
      group: link.group === null ? null : link.group.slice(0, LINK_NAME_MAX),
    }));
}
