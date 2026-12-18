import { Plus, SquareTerminal, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  completeTag,
  FOCUS_LENGTHS,
  FOCUS_TYPED_MAX,
  LINKS_MAX,
  knownTags,
  lastChoice,
  lengthWords,
  nextColour,
  parseFocusName,
  recentFocuses,
  STRIP_QUESTION,
  tagSuggestions,
  writeFocusName,
} from '@shared/focus.ts';
import type { Focus, FocusLength, FocusLink, Linkable } from '@shared/focus.ts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  attempt,
  categoryColour,
  currentLinks,
  linkables,
  openFocusLog,
  putFocusOff,
} from '@/lib/focus-actions.ts';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/app-store.ts';
import type { EndedFocus } from '@/store/app-store.ts';

const chip =
  'flex h-8 items-center gap-2 rounded-md border px-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-focus';
const chipOff = 'border-line text-ink-muted hover:text-ink';
const chipOn = 'border-focus bg-focus-wash text-ink';
const quiet =
  'flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-ink-faint outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-focus';

interface FocusDialogProps {
  /** The app opened it by itself, because there has been no focus for a while */
  asked: boolean;
  /** A focus has just ended, and this asks what is next */
  ended: EndedFocus | null;
  /** The focus being changed, or null when starting one */
  editing: Focus | null;
  onClose: () => void;
}

interface Section {
  /** The group's name, or null for sessions with no group */
  group: string | null;
  sessions: Array<Linkable>;
}

/** The sessions by group, in the sidebar's order. */
function sections(sessions: ReadonlyArray<Linkable>): Array<Section> {
  const found: Array<Section> = [];
  for (const session of sessions) {
    const section = found.find((candidate) => candidate.group === session.group);
    if (section) {
      section.sessions.push(session);
    } else {
      found.push({ group: session.group, sessions: [session] });
    }
  }
  // Sessions with no group come last here, under their own heading.
  return [...found.filter((s) => s.group !== null), ...found.filter((s) => s.group === null)];
}

/** The menu that links sessions to the focus: the one you are in first, then by group. */
function LinkMenu({
  links,
  onChange,
}: {
  links: Array<FocusLink>;
  onChange: (links: Array<FocusLink>) => void;
}) {
  const selectedId = useAppStore((state) => state.selectedId);
  const open = linkables();
  const here = open.find((session) => session.sessionId === selectedId);
  const linked = (session: Linkable): boolean =>
    links.some((link) => link.sessionId === session.sessionId);

  const setLinked = (changed: ReadonlyArray<Linkable>, on: boolean): void => {
    const ids = new Set(changed.map((session) => session.sessionId));
    const kept = links.filter((link) => !ids.has(link.sessionId));
    onChange(on ? [...kept, ...changed].slice(0, LINKS_MAX) : kept);
  };

  const item = (session: Linkable) => (
    <DropdownMenuCheckboxItem
      key={session.sessionId}
      checked={linked(session)}
      onCheckedChange={(on) => setLinked([session], on)}
    >
      <span className="truncate">{session.name}</span>
    </DropdownMenuCheckboxItem>
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={links.length === 0 ? cn(chip, chipOff, 'gap-1.5 px-2.5') : quiet}
        data-link-sessions
      >
        <Plus className="size-3.5" />
        {links.length === 0 ? 'Link sessions' : 'Link'}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80">
        {here && (
          <DropdownMenuGroup>
            <DropdownMenuLabel className="text-ink-faint">You are here</DropdownMenuLabel>
            {item(here)}
          </DropdownMenuGroup>
        )}
        {sections(open.filter((session) => session !== here)).map((section) => {
          const ticked = section.sessions.filter(linked).length;
          const all = ticked === section.sessions.length;
          return (
            <DropdownMenuGroup key={section.group ?? ''}>
              {/* A group's name ticks all of its sessions, or unticks them when all are ticked. */}
              <DropdownMenuItem
                closeOnClick={false}
                onClick={() => setLinked(section.sessions, !all)}
                className="mt-1 text-xs font-medium text-ink-muted"
              >
                <span className="truncate">{section.group ?? 'No group'}</span>
                <span className="ml-auto text-ink-faint">
                  {ticked} of {section.sessions.length}
                </span>
              </DropdownMenuItem>
              {section.sessions.map(item)}
            </DropdownMenuGroup>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * A small field for the name of a category made without leaving the dialog. When
 * it is done it says whether the keys are still in it: they are after Return or
 * Esc, and not when you clicked something else.
 */
function NewCategory({ onDone }: { onDone: (id: string | null, keysHere: boolean) => void }) {
  const categories = useAppStore((state) => state.focus.categories);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  // Not when you clicked elsewhere while the category was being saved.
  const keysHere = (): boolean => document.activeElement === input.current;

  const create = async (): Promise<void> => {
    const result = await attempt(
      window.api.focus.createCategory({ name, colour: nextColour(categories) }),
      'The category could not be made.',
    );
    if (result === null) {
      onDone(null, keysHere());
    } else if (result.ok) {
      onDone(result.category.id, keysHere());
    } else {
      setProblem(true);
    }
  };

  return (
    <input
      ref={input}
      autoFocus
      value={name}
      placeholder="Its name"
      aria-label="New category"
      aria-invalid={problem}
      spellCheck={false}
      onChange={(event) => {
        setName(event.target.value);
        setProblem(false);
      }}
      onBlur={() => onDone(null, false)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          // The name is kept; the dialog is not sent.
          event.preventDefault();
          void create();
        } else if (event.key === 'Escape') {
          // Esc drops the name, not the whole dialog.
          event.stopPropagation();
          onDone(null, true);
        }
      }}
      className={cn(
        'h-8 w-36 rounded-md border bg-surface-terminal px-2.5 text-sm outline-none select-text',
        problem ? 'border-state-failed' : 'border-focus',
      )}
    />
  );
}

/**
 * One dialog says what you are focusing on. It starts a focus, asks what is
 * next when one has ended, and changes one that is running or in the log.
 */
export function FocusDialog({ asked, ended, editing, onClose }: FocusDialogProps) {
  const focus = useAppStore((state) => state.focus);
  const log = useAppStore((state) => state.focusLog);
  const now = useAppStore((state) => state.now);
  const field = useRef<HTMLInputElement>(null);

  const from = editing ?? ended;
  const running = editing !== null && editing.endedAt === null;
  const known = (id: string | null): string | null =>
    focus.categories.some((category) => category.id === id) ? id : null;

  const [last] = useState(() => lastChoice(log, focus.current));
  const [started] = useState(() => (from ? writeFocusName(from.name, from.tags) : ''));
  const [typed, setTyped] = useState(started);
  const [minutes, setMinutes] = useState<FocusLength>(
    () => FOCUS_LENGTHS.find((length) => length === ended?.minutes) ?? last.minutes,
  );
  const [categoryId, setCategoryId] = useState(() =>
    known(from ? from.categoryId : last.categoryId),
  );
  const [links, setLinks] = useState<Array<FocusLink>>(() => {
    const open = new Set(linkables().map((session) => session.sessionId));
    const kept = currentLinks(from?.links ?? []);
    // A new focus links only to sessions that are still open.
    return editing ? kept : kept.filter((link) => open.has(link.sessionId));
  });
  const [addingCategory, setAddingCategory] = useState(false);
  const [problem, setProblem] = useState(false);
  const [saving, setSaving] = useState(false);
  // How long there had been no focus when the dialog opened; it does not count on while you read.
  const [without] = useState(() => lengthWords(now - focus.withoutSince));

  // The running focus's tags count too: it is not in the log until it ends.
  const suggestions = tagSuggestions(
    typed,
    knownTags(focus.current ? [...log, focus.current] : log),
  );
  const recents = editing === null && typed.trim() === '' ? recentFocuses(log) : [];

  /** Gives the keys to the name, at its end: typing adds to it, and Return sends the dialog. */
  const backToName = (): void => {
    const name = field.current;
    if (name !== null) {
      name.focus();
      // Getting the keys selects the whole name, which the next letter would replace.
      name.setSelectionRange(name.value.length, name.value.length);
    }
  };

  const dismiss = (): void => {
    if (editing === null) {
      // Putting the question off puts it off for a while, however it was closed.
      putFocusOff();
    }
    onClose();
  };

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (parseFocusName(typed).name === '') {
      setProblem(true);
      field.current?.focus();
      return;
    }
    setSaving(true);
    const result = await attempt(
      editing
        ? window.api.focus.edit(editing.id, {
            name: typed,
            categoryId,
            links: running ? currentLinks(links) : null,
          })
        : window.api.focus.start({
            name: typed,
            minutes,
            categoryId,
            links: currentLinks(links),
          }),
      editing ? 'The change could not be saved.' : 'The focus could not be started.',
    );
    setSaving(false);
    if (result?.ok === true) {
      onClose();
    } else if (result !== null) {
      setProblem(true);
    }
  };

  const title = editing ? 'Edit focus' : ended ? 'Time is up. What now?' : STRIP_QUESTION;
  const confirm = editing
    ? 'Save'
    : ended && typed.trim() === started.trim()
      ? 'Keep going'
      : 'Start';

  return (
    <Dialog open onOpenChange={(open) => !open && dismiss()}>
      <DialogContent
        showCloseButton={false}
        className="w-130 max-w-130 gap-4 rounded-xl p-6 sm:max-w-130"
        data-focus-dialog
      >
        <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4.5" noValidate>
          <div className="flex flex-col gap-1">
            <DialogTitle className="text-lg leading-7 font-semibold">{title}</DialogTitle>
            {ended && (
              <DialogDescription className="text-sm text-ink-muted" data-focus-context>
                {lengthWords(ended.spentMs)} on {ended.name} is in the log.
              </DialogDescription>
            )}
            {!ended && !editing && asked && (
              <DialogDescription className="text-sm text-state-needs-you" data-focus-context>
                No focus for {without}.
              </DialogDescription>
            )}
            {!ended && !editing && !asked && focus.current && (
              <DialogDescription className="text-sm text-ink-muted" data-focus-context>
                Starting this ends {focus.current.name} and keeps the time it had.
              </DialogDescription>
            )}
            {(editing || (!ended && !asked && !focus.current)) && (
              <DialogDescription className="sr-only">
                Name it, and choose its category and sessions.
              </DialogDescription>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Input
              ref={field}
              autoFocus
              value={typed}
              maxLength={FOCUS_TYPED_MAX}
              placeholder="One thing, in a few words. Add #tags if you like"
              aria-label="What you are focusing on"
              aria-invalid={problem}
              aria-describedby={problem ? 'focus-name-problem' : undefined}
              spellCheck={false}
              onChange={(event) => {
                setTyped(event.target.value);
                setProblem(false);
              }}
              onFocus={(event) => event.target.select()}
              className="h-10 rounded-md px-3 text-sm select-text"
            />
            {problem && (
              <p
                id="focus-name-problem"
                role="alert"
                className="text-xs font-medium text-state-failed"
              >
                Say what you are focusing on.
              </p>
            )}
            {suggestions.length > 0 && (
              <div className="flex flex-wrap gap-1.5" data-tag-suggestions>
                {suggestions.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      setTyped(completeTag(typed, tag));
                      field.current?.focus();
                    }}
                    className="rounded-sm bg-surface-selected px-1.5 py-0.5 text-xs font-medium text-ink-muted outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-focus"
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            )}
          </div>

          {recents.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-ink-muted">Recent</span>
              <ul
                className="flex flex-col rounded-lg border border-line bg-surface-terminal p-1"
                data-recent-focuses
              >
                {recents.map((recent) => {
                  const category = focus.categories.find((c) => c.id === recent.categoryId);
                  return (
                    <li key={recent.name}>
                      <button
                        type="button"
                        onClick={() => {
                          setTyped(writeFocusName(recent.name, recent.tags));
                          setCategoryId(known(recent.categoryId));
                          field.current?.focus();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-sm px-2.5 py-2 text-left outline-none hover:bg-surface-selected/60 focus-visible:ring-2 focus-visible:ring-focus"
                      >
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ background: categoryColour(category?.colour) }}
                        />
                        <span className="min-w-0 flex-1 truncate text-sm">{recent.name}</span>
                        <span className="shrink-0 text-xs font-medium text-ink-faint">
                          {category?.name ?? ''}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {!editing && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-ink-muted">For</span>
              <div className="flex gap-2" role="group" aria-label="For">
                {FOCUS_LENGTHS.map((length) => (
                  <button
                    key={length}
                    type="button"
                    aria-pressed={minutes === length}
                    onClick={() => setMinutes(length)}
                    className={cn(chip, minutes === length ? chipOn : chipOff)}
                  >
                    {length} min
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-ink-muted">Category</span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Category">
              {focus.categories.map((category) => (
                <button
                  key={category.id}
                  type="button"
                  aria-pressed={categoryId === category.id}
                  // Clicking the chosen one again clears it: a focus can have no category.
                  onClick={() => setCategoryId(categoryId === category.id ? null : category.id)}
                  className={cn(chip, categoryId === category.id ? chipOn : chipOff)}
                >
                  <span
                    className="size-2 rounded-full"
                    style={{ background: categoryColour(category.colour) }}
                  />
                  {category.name}
                </button>
              ))}
              {addingCategory ? (
                <NewCategory
                  onDone={(id, keysHere) => {
                    if (keysHere) {
                      // Before the field goes. Keys left in a field that is gone
                      // fall to the dialog itself, where Return starts nothing.
                      backToName();
                    }
                    setAddingCategory(false);
                    if (id !== null) {
                      setCategoryId(id);
                    }
                  }}
                />
              ) : (
                <button type="button" onClick={() => setAddingCategory(true)} className={quiet}>
                  <Plus className="size-3.5" />
                  New
                </button>
              )}
            </div>
          </div>

          {(editing === null || running) && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-ink-muted">Sessions</span>
              <div className="flex flex-wrap items-center gap-2" data-focus-links>
                {links.map((link) => (
                  <span key={link.sessionId} className={cn(chip, 'gap-1.5 border-line px-2.5')}>
                    <SquareTerminal className="size-3.5 shrink-0 text-ink-muted" />
                    <span className="max-w-44 truncate">{link.name}</span>
                    <button
                      type="button"
                      aria-label={`Unlink ${link.name}`}
                      onClick={() =>
                        setLinks(links.filter((kept) => kept.sessionId !== link.sessionId))
                      }
                      className="rounded-sm text-ink-faint outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-focus"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
                <LinkMenu links={links} onChange={setLinks} />
                {links.length === 0 && (
                  <span className="text-xs font-medium text-ink-faint">Optional</span>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center gap-2.5">
            <div className="flex-1">
              {!editing && (
                <button
                  type="button"
                  onClick={() => {
                    dismiss();
                    openFocusLog();
                  }}
                  className="flex items-center gap-2 rounded-sm text-sm font-medium text-ink-muted outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-focus"
                >
                  Focus log
                  <span className="font-keys text-xs font-medium text-ink-faint">⇧⌘L</span>
                </button>
              )}
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={dismiss}
              className="h-9 rounded-md px-4"
            >
              {editing ? 'Cancel' : 'Not now'}
            </Button>
            <Button type="submit" disabled={saving} className="h-9 rounded-md px-4">
              {confirm}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
