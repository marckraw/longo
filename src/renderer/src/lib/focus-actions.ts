// Things the window does with a focus. Components call these, so the order of
// the steps and the wording of a message live in one place.

import { toast } from 'sonner';
import {
  ASK_OVER_MS,
  endsAt,
  freshLinks,
  isOver,
  isPresent,
  overMs,
  SNOOZE_MS,
  whatToAsk,
} from '@shared/focus.ts';
import type { CategoryColour, Focus, FocusCategory, FocusLink, Linkable } from '@shared/focus.ts';
import { copyDay, dayTitle } from '@shared/focus-log.ts';
import type { LogDay } from '@shared/focus-log.ts';
import { sessionName } from '@shared/session-labels.ts';
import { initialStatus } from '@shared/session-state.ts';
import { orderedSessions, useAppStore } from '@/store/app-store.ts';
import { focusTerminal } from '@/terminal/terminal-registry.ts';

let lastKeyAt = 0;
let lastActiveAt = 0;

/** A key was pressed somewhere in the window. The app does not interrupt typing. */
export function noteKey(): void {
  lastKeyAt = Date.now();
  lastActiveAt = lastKeyAt;
}

/** The pointer moved or was pressed in the window: you are here. */
export function noteActivity(): void {
  lastActiveAt = Date.now();
}

/** A category's colour as CSS, or a quiet grey for a focus with no category. */
export function categoryColour(colour: CategoryColour | null | undefined): string {
  return colour ? `var(--category-${colour})` : 'var(--ink-faint)';
}

export function categoryOf(
  categories: ReadonlyArray<FocusCategory>,
  id: string | null | undefined,
): FocusCategory | null {
  return categories.find((category) => category.id === id) ?? null;
}

/** Every open session as a focus can link to it, in the sidebar's order. */
export function linkables(): Array<Linkable> {
  const { sessions, groups, splits, statuses } = useAppStore.getState();
  return orderedSessions(sessions, groups, splits).map((session) => ({
    sessionId: session.id,
    name: sessionName(session, statuses[session.id] ?? initialStatus(0)),
    group: groups.find((group) => group.id === session.groupId)?.name ?? null,
  }));
}

/** The links with the names their sessions have now. */
export function currentLinks(links: ReadonlyArray<FocusLink>): Array<FocusLink> {
  return freshLinks(links, linkables());
}

/** Gives the keys back to the terminal, unless the focus log is over it. */
function backToTerminal(): void {
  const { selectedId, view } = useAppStore.getState();
  if (selectedId && view === 'terminal') {
    focusTerminal(selectedId);
  }
}

/**
 * Does something the main process may refuse or fail at. A failure is said out
 * loud, in a line at the foot of the sidebar, and answered with null.
 */
export async function attempt<Answer>(
  work: Promise<Answer>,
  failed: string,
): Promise<Answer | null> {
  try {
    return await work;
  } catch {
    toast(failed, { duration: 6000 });
    return null;
  }
}

/** Holds the focus question off for a while: "Not now". */
export function snoozeFocus(): void {
  useAppStore.getState().snoozeFocus(Date.now() + SNOOZE_MS);
}

/**
 * Closing a focus dialog without answering it. If it was a question the app
 * would ask again by itself, with no focus or with one over its time, that
 * question is put off for a while. A focus that is running loses nothing.
 */
export function putFocusOff(): void {
  const { current } = useAppStore.getState().focus;
  if (current === null || isOver(current, Date.now())) {
    snoozeFocus();
  }
}

let settling = false;

/**
 * Ends the running focus, with or without the time past its end, and asks what
 * is next with its name filled in.
 */
export async function settleFocus(countOver: boolean): Promise<void> {
  const state = useAppStore.getState();
  const { current } = state.focus;
  if (current === null || settling) {
    return;
  }
  settling = true;
  try {
    const now = Date.now();
    const links = currentLinks(current.links);
    const ended = await attempt(
      window.api.focus.finish({ countOver, links }).then(() => true),
      'The focus could not be ended. It is still counting.',
    );
    if (ended === null) {
      // Not asked again at once: that would say the same thing every second.
      snoozeFocus();
      state.openDialog(null);
      return;
    }
    state.openDialog({
      kind: 'focus',
      asked: false,
      ended: {
        name: current.name,
        tags: current.tags,
        categoryId: current.categoryId,
        links,
        minutes: current.minutes,
        spentMs: endsAt(current, now, countOver) - current.startedAt,
      },
    });
  } finally {
    settling = false;
  }
}

/**
 * Opens whatever is the next thing to say about focus. With a focus over its
 * time that is the question of what is next, after asking about the extra
 * time if there is a lot of it. Otherwise it is the dialog to start one.
 */
export async function openFocus(asked = false): Promise<void> {
  const state = useAppStore.getState();
  const { current } = state.focus;
  const now = Date.now();
  if (current !== null && isOver(current, now)) {
    if (overMs(current, now) >= ASK_OVER_MS) {
      state.openDialog({ kind: 'focus-over' });
      return;
    }
    await settleFocus(true);
    return;
  }
  state.openDialog({ kind: 'focus', asked, ended: null });
}

/** Once a second: opens a focus dialog by itself if it is time to, and you are not busy. */
export function askIfDue(): void {
  const state = useAppStore.getState();
  const menuOpen =
    document.querySelector(
      '[data-slot="dropdown-menu-content"], [data-slot="context-menu-content"]',
    ) !== null;
  const now = Date.now();
  // A QA run keeps its window off screen, where it is never the one in front.
  const inFront = window.api.qa || document.hasFocus();
  const ask = whatToAsk({
    now,
    current: state.focus.current,
    withoutSince: state.focus.withoutSince,
    snoozedUntil: state.focusSnoozedUntil,
    lastKeyAt,
    busy: settling || state.dialog !== null || state.renamingId !== null || menuOpen,
    present: isPresent(now, lastActiveAt, inFront),
    asks: state.settings.askFocus,
  });
  if (ask !== null) {
    void openFocus(ask === 'focus');
  }
}

/** Ends the running focus now and keeps the time really spent. Nothing is asked. */
export async function finishFocusNow(): Promise<void> {
  const { current } = useAppStore.getState().focus;
  if (current === null) {
    return;
  }
  await attempt(
    window.api.focus.finish({ countOver: true, links: currentLinks(current.links) }),
    'The focus could not be ended. It is still running.',
  );
  backToTerminal();
}

export async function addFocusMinutes(): Promise<void> {
  await attempt(window.api.focus.addMinutes(), 'The ten minutes could not be added.');
  backToTerminal();
}

/** Opens the focus log over the terminal. A focus question that was open is put off. */
export function openFocusLog(): void {
  const state = useAppStore.getState();
  const asking = state.dialog?.kind === 'focus' || state.dialog?.kind === 'focus-over';
  if (asking) {
    putFocusOff();
  }
  state.openDialog(null);
  state.showView('focus-log');
}

/** Shift Command L: opens the focus log, or closes it. */
export function toggleFocusLog(): void {
  if (useAppStore.getState().view === 'focus-log') {
    closeFocusLog();
  } else {
    openFocusLog();
  }
}

export function closeFocusLog(): void {
  useAppStore.getState().showView('terminal');
  backToTerminal();
}

/** Reads the log again. Called whenever the main process says it changed. */
export async function refreshFocusLog(): Promise<void> {
  useAppStore.getState().setFocusLog(await window.api.focus.log());
}

/** Deletes a focus from the log without asking, because Undo puts it back. */
export async function deleteLoggedFocus(focus: Focus): Promise<void> {
  const removed = await attempt(
    window.api.focus.remove(focus.id),
    `${focus.name} could not be deleted.`,
  );
  if (removed === null) {
    return;
  }
  toast(`${removed.name} deleted from the log.`, {
    duration: 8000,
    action: {
      label: 'Undo',
      onClick: () => {
        void window.api.focus.restore(removed);
      },
    },
  });
}

/** Puts a day on the clipboard as plain text, and says so. */
export async function copyLogDay(day: LogDay): Promise<void> {
  const { categories } = useAppStore.getState().focus;
  const copied = await attempt(
    window.api.clipboard.write(copyDay(day, categories)).then(() => true),
    'The day could not be copied.',
  );
  if (copied) {
    toast(`Copied ${dayTitle(day.day)}.`, { duration: 3000 });
  }
}
