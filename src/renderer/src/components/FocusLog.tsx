import { ChevronDown, Copy, Ellipsis, SquareTerminal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { clockTime, focusClock, knownTags, lengthWords } from '@shared/focus.ts';
import type { Focus, FocusCategory } from '@shared/focus.ts';
import {
  dayLabel,
  dayStart,
  dayTitle,
  focusCount,
  logDays,
  logWeeks,
  NO_FILTER,
  spentMs,
  weekBars,
  weekLabel,
  weekStart,
} from '@shared/focus-log.ts';
import type { LogDay, LogFilter, LogPart } from '@shared/focus-log.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  categoryColour,
  categoryOf,
  closeFocusLog,
  copyLogDay,
  deleteLoggedFocus,
} from '@/lib/focus-actions.ts';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/app-store.ts';

const ANY_TAG = '';
/** The tallest a day's bar in the week gets, in points. */
const BAR_HEIGHT = 56;

const filterChip =
  'flex h-7 items-center gap-2 rounded-md border px-2.5 text-sm font-medium outline-none no-drag focus-visible:ring-2 focus-visible:ring-focus';
const chipOff = 'border-line text-ink-muted hover:text-ink';
const chipOn = 'border-focus bg-focus-wash text-ink';

/** A length of time split by category, as coloured pieces side by side or stacked. */
function Pieces({
  parts,
  categories,
  size,
  across,
}: {
  parts: ReadonlyArray<LogPart>;
  categories: ReadonlyArray<FocusCategory>;
  /** How long the whole is in points, along the direction it is laid out */
  size: number;
  across: boolean;
}) {
  const total = parts.reduce((sum, part) => sum + part.ms, 0);
  if (total === 0) {
    return null;
  }
  return parts.map((part) => {
    const length = Math.max(2, Math.round((size * part.ms) / total));
    return (
      <span
        key={part.categoryId ?? 'none'}
        className="rounded-sm"
        style={{
          background: categoryColour(categoryOf(categories, part.categoryId)?.colour),
          ...(across ? { width: length } : { height: length }),
        }}
      />
    );
  });
}

function FocusRow({ focus, running }: { focus: Focus; running: boolean }) {
  const categories = useAppStore((state) => state.focus.categories);
  const openDialog = useAppStore((state) => state.openDialog);
  const category = categoryOf(categories, focus.categoryId);

  return (
    <li
      className="group flex items-center gap-3.5 rounded-md px-3 py-2 hover:bg-surface-selected/60"
      data-log-focus={focus.name}
    >
      <span className="w-11 shrink-0 font-mono text-[13px] text-ink-faint">
        {clockTime(focus.startedAt)}
      </span>
      <span
        className="size-2 shrink-0 rounded-full"
        style={{ background: categoryColour(category?.colour) }}
      />
      <span className="shrink truncate text-sm select-text">{focus.name}</span>
      <span className="flex min-w-0 flex-1 items-center gap-2.5 text-xs font-medium">
        {focus.tags.length > 0 && (
          <span className="shrink-0 text-ink-muted">
            {focus.tags.map((tag) => `#${tag}`).join(' ')}
          </span>
        )}
        {focus.links.length > 0 && (
          <span className="flex min-w-0 items-center gap-1.5 text-ink-faint">
            <SquareTerminal className="size-3 shrink-0" />
            <span className="truncate">{focus.links.map((link) => link.name).join(', ')}</span>
          </span>
        )}
      </span>
      <span className="shrink-0 text-xs font-medium text-ink-faint">{category?.name ?? ''}</span>
      <span className="w-18 shrink-0 text-right text-xs font-medium">
        {lengthWords(spentMs(focus))}
      </span>
      {running ? (
        <span className="w-8 shrink-0 text-right text-xs font-medium text-ink-faint">now</span>
      ) : (
        <span className="flex w-8 shrink-0 justify-end">
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`More for ${focus.name}`}
              className="rounded-sm p-0.5 text-ink-muted opacity-0 outline-none group-hover:opacity-100 hover:text-ink focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-focus data-popup-open:opacity-100"
            >
              <Ellipsis className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuItem
                onClick={() => openDialog({ kind: 'edit-focus', focusId: focus.id })}
              >
                Edit…
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={() => void deleteLoggedFocus(focus)}>
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      )}
    </li>
  );
}

function DayPage({
  day,
  filter,
  runningId,
}: {
  day: LogDay;
  filter: LogFilter;
  runningId: string | null;
}) {
  const categories = useAppStore((state) => state.focus.categories);
  const only = [
    filter.categoryId === null ? null : (categoryOf(categories, filter.categoryId)?.name ?? null),
    filter.tag === null ? null : `#${filter.tag}`,
  ].filter((word) => word !== null);

  return (
    <section className="flex min-w-0 flex-1 flex-col gap-6 overflow-y-auto px-8 py-6" data-log-day>
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="truncate text-[22px] leading-7 font-semibold">{dayTitle(day.day)}</h2>
          <p className="text-sm text-ink-muted" data-log-day-total>
            {lengthWords(day.totalMs)} in {focusCount(day.focuses.length)}
            {only.length > 0 && `, ${only.join(' and ')} only`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void copyLogDay(day)}
          className="flex h-9 shrink-0 items-center gap-2 rounded-md border border-line px-3.5 text-sm font-medium outline-none hover:bg-surface-selected/60 focus-visible:ring-2 focus-visible:ring-focus"
        >
          <Copy className="size-3.5 text-ink-muted" />
          Copy day
        </button>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-sm">
          {day.parts.map((part) => (
            <span
              key={part.categoryId ?? 'none'}
              className="h-full rounded-sm"
              style={{
                background: categoryColour(categoryOf(categories, part.categoryId)?.colour),
                flexGrow: part.ms,
                flexBasis: 0,
                minWidth: 2,
              }}
            />
          ))}
        </div>
        <ul className="flex flex-wrap gap-x-6 gap-y-1 text-xs font-medium" data-log-parts>
          {day.parts.map((part) => {
            const category = categoryOf(categories, part.categoryId);
            return (
              <li key={part.categoryId ?? 'none'} className="flex items-center gap-2">
                <span
                  className="size-2 rounded-full"
                  style={{ background: categoryColour(category?.colour) }}
                />
                <span>{category?.name ?? 'No category'}</span>
                <span className="text-ink-muted">{lengthWords(part.ms)}</span>
              </li>
            );
          })}
        </ul>
      </div>

      <ul className="flex flex-col gap-0.5">
        {day.focuses.map((focus) => (
          <FocusRow key={focus.id} focus={focus} running={focus.id === runningId} />
        ))}
      </ul>
    </section>
  );
}

/**
 * The focus log: what you did, by day. It lies over the terminal, which keeps
 * running under it; the sidebar stays. On the left, the week and its days; on
 * the right, one day.
 */
export function FocusLog() {
  const log = useAppStore((state) => state.focusLog);
  const focus = useAppStore((state) => state.focus);
  const now = useAppStore((state) => state.now);
  const sidebarOpen = useAppStore((state) => state.sidebarOpen);
  const openDialog = useAppStore((state) => state.openDialog);
  const [filter, setFilter] = useState<LogFilter>(NO_FILTER);
  const [chosen, setChosen] = useState<number | null>(null);
  const page = useRef<HTMLDivElement>(null);

  // Keys go to the log, not to the terminal under it.
  useEffect(() => {
    page.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const busy =
        useAppStore.getState().dialog !== null ||
        document.querySelector('[data-slot="dropdown-menu-content"]') !== null;
      if (event.key === 'Escape' && !busy) {
        // The key closes the log and goes no further: not to the terminal under it.
        event.preventDefault();
        event.stopPropagation();
        closeFocusLog();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const { categories, current } = focus;
  // The running focus is in the log as far as it has got.
  const entries = current ? [...log, { ...current, endedAt: focusClock(current, now) }] : log;
  const days = logDays(entries, categories, filter);
  const weeks = logWeeks(days);
  const tags = knownTags(entries);

  const today = dayStart(now);
  const thisWeek = weekStart(now);
  const week = weeks.find((candidate) => candidate.start === thisWeek);
  const bars = weekBars(days, thisWeek);
  const tallest = Math.max(1, ...bars.map((bar) => bar.totalMs));
  const longest = Math.max(1, ...days.map((day) => day.totalMs));
  // It opens on today, or on the newest day there is. A chosen day that is no
  // longer listed, deleted or filtered away, gives way to that too.
  const listed = (day: number | null): boolean => days.some((candidate) => candidate.day === day);
  const shownDay = listed(chosen) ? chosen : listed(today) ? today : days[0]?.day;
  const shown = days.find((day) => day.day === shownDay);
  const filtered = filter.categoryId !== null || filter.tag !== null;

  return (
    <div
      ref={page}
      tabIndex={-1}
      className="absolute inset-0 z-10 flex flex-col bg-surface-terminal outline-none"
      data-focus-log
    >
      <header
        className={cn(
          'flex h-13 shrink-0 items-center justify-between gap-4 border-b border-line pr-6 drag-region',
          sidebarOpen ? 'pl-6' : 'pl-22',
        )}
      >
        <h1 className="text-lg font-semibold">Focus log</h1>
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            aria-pressed={!filtered}
            onClick={() => setFilter(NO_FILTER)}
            className={cn(filterChip, filtered ? chipOff : chipOn)}
          >
            All
          </button>
          {categories.map((category) => (
            <button
              key={category.id}
              type="button"
              aria-pressed={filter.categoryId === category.id}
              onClick={() =>
                setFilter({
                  ...filter,
                  categoryId: filter.categoryId === category.id ? null : category.id,
                })
              }
              className={cn(filterChip, filter.categoryId === category.id ? chipOn : chipOff)}
            >
              <span
                className="size-2 rounded-full"
                style={{ background: categoryColour(category.colour) }}
              />
              <span className="max-w-32 truncate">{category.name}</span>
            </button>
          ))}
          {tags.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(filterChip, 'gap-1.5', filter.tag === null ? chipOff : chipOn)}
                data-tag-filter
              >
                {filter.tag === null ? '# Any tag' : `#${filter.tag}`}
                <ChevronDown className="size-3 text-ink-faint" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuRadioGroup
                  value={filter.tag ?? ANY_TAG}
                  onValueChange={(value: string) =>
                    setFilter({ ...filter, tag: value === ANY_TAG ? null : value })
                  }
                >
                  <DropdownMenuRadioItem value={ANY_TAG}>Any tag</DropdownMenuRadioItem>
                  {tags.map((tag) => (
                    <DropdownMenuRadioItem key={tag} value={tag}>
                      <span className="truncate">#{tag}</span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <button
            type="button"
            onClick={() => openDialog({ kind: 'categories' })}
            className="flex h-7 items-center rounded-md px-2.5 text-sm font-medium text-ink-muted outline-none no-drag hover:text-ink focus-visible:ring-2 focus-visible:ring-focus"
          >
            Categories…
          </button>
          <button
            type="button"
            aria-label="Close the focus log"
            onClick={closeFocusLog}
            className="rounded-sm border border-line px-1.5 font-keys text-xs/5 font-medium text-ink-faint outline-none no-drag hover:text-ink focus-visible:ring-2 focus-visible:ring-focus"
          >
            esc
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <nav
          className="flex w-80 shrink-0 flex-col gap-5 overflow-y-auto border-r border-line px-4 py-5"
          aria-label="Days"
        >
          <div className="flex flex-col gap-3.5 px-2.5" data-log-week>
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-medium text-ink-muted">
                This week
                {filter.categoryId !== null &&
                  `, ${categoryOf(categories, filter.categoryId)?.name ?? ''}`}
                {filter.tag !== null && `, #${filter.tag}`}
              </span>
              <span className="text-[22px] leading-7 font-semibold" data-log-week-total>
                {lengthWords(week?.totalMs ?? 0)}
              </span>
              <span className="text-xs text-ink-faint">in {focusCount(week?.count ?? 0)}</span>
            </div>
            <div className="flex items-end gap-2">
              {bars.map((bar) => (
                <div key={bar.day} className="flex flex-1 flex-col items-center gap-1.5">
                  {bar.totalMs === 0 ? (
                    <span className="h-0.5 w-full bg-line" />
                  ) : (
                    <span className="flex w-full flex-col-reverse gap-px overflow-hidden rounded-t-sm">
                      <Pieces
                        parts={bar.parts}
                        categories={categories}
                        size={Math.max(4, (BAR_HEIGHT * bar.totalMs) / tallest)}
                        across={false}
                      />
                    </span>
                  )}
                  <span
                    className={cn(
                      'text-xs font-medium',
                      bar.day === shownDay ? 'text-ink' : 'text-ink-faint',
                    )}
                  >
                    {bar.letter}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-0.5">
            {weeks.map((listed) => (
              <div key={listed.start} className="flex flex-col gap-0.5">
                {listed.start !== thisWeek && (
                  <span className="px-2.5 pt-3 pb-1 text-xs font-medium text-ink-faint">
                    {weekLabel(listed.start, now)}, {lengthWords(listed.totalMs)}
                  </span>
                )}
                {listed.days.map((day) => (
                  <button
                    key={day.day}
                    type="button"
                    aria-current={day.day === shownDay ? 'true' : undefined}
                    onClick={() => setChosen(day.day)}
                    className={cn(
                      'flex flex-col gap-1.5 rounded-lg px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-focus',
                      day.day === shownDay ? 'bg-surface-selected' : 'hover:bg-surface-selected/50',
                    )}
                    data-log-day-row
                  >
                    <span className="flex w-full items-baseline justify-between gap-2">
                      <span className="truncate text-sm font-semibold">
                        {dayLabel(day.day, now)}
                      </span>
                      <span className="shrink-0 text-xs font-medium text-ink-muted">
                        {lengthWords(day.totalMs)}
                      </span>
                    </span>
                    <span className="flex h-1 gap-px">
                      <Pieces
                        parts={day.parts}
                        categories={categories}
                        size={Math.max(6, (268 * day.totalMs) / longest)}
                        across
                      />
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </nav>

        {shown ? (
          <DayPage day={shown} filter={filter} runningId={current?.id ?? null} />
        ) : (
          <section className="flex flex-1 flex-col items-start justify-center gap-2 px-16">
            <p className="text-lg font-semibold">
              {filtered ? 'Nothing here with this filter.' : 'Nothing in the log yet.'}
            </p>
            <p className="text-sm text-ink-muted">
              {filtered
                ? 'All puts the rest back.'
                : 'Say what you are focusing on. When it ends, it is kept here.'}
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
