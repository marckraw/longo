import type { ReactNode } from 'react';
import { focusStrip } from '@shared/focus.ts';
import type { Strip } from '@shared/focus.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  addFocusMinutes,
  categoryColour,
  categoryOf,
  finishFocusNow,
  openFocus,
  toggleFocusLog,
} from '@/lib/focus-actions.ts';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/app-store.ts';

/** A ring that empties as the focus's time goes, in its category's colour. */
function Ring({ left, colour }: { left: number; colour: string }) {
  const radius = 6;
  const around = 2 * Math.PI * radius;
  return (
    <svg viewBox="0 0 16 16" className="size-4 -rotate-90" aria-hidden="true">
      <circle cx="8" cy="8" r={radius} fill="none" strokeWidth="2" className="stroke-line" />
      <circle
        cx="8"
        cy="8"
        r={radius}
        fill="none"
        strokeWidth="2"
        strokeLinecap="round"
        stroke={colour}
        strokeDasharray={`${left * around} ${around}`}
      />
    </svg>
  );
}

function marker(strip: Strip, colour: string): ReactNode {
  switch (strip.state) {
    case 'focusing':
      return <Ring left={strip.left} colour={colour} />;
    case 'over':
      return <span className="size-2.5 rounded-full bg-state-needs-you" />;
    case 'drifting':
      return <span className="size-3 rounded-full border-[1.5px] border-state-needs-you" />;
    case 'none':
      return <span className="size-3 rounded-full border-[1.5px] border-ink-faint" />;
  }
}

function rowClass(strip: Strip): string {
  return cn(
    'flex w-full items-start gap-2.5 rounded-lg px-3 py-2.5 text-left outline-none',
    'focus-visible:ring-2 focus-visible:ring-focus',
    strip.state === 'none' && 'hover:bg-surface-selected/50',
    (strip.state === 'drifting' || strip.state === 'over') && 'bg-state-needs-you-wash',
    strip.state === 'focusing' && 'bg-surface-raised ring-1 ring-line ring-inset',
  );
}

function Words({ strip, colour }: { strip: Strip; colour: string }) {
  const asking = strip.state === 'drifting' || strip.state === 'over';
  const idle = strip.state === 'none' || strip.state === 'drifting';
  return (
    <>
      <span className="flex h-5 w-4 shrink-0 items-center justify-center">
        {marker(strip, colour)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          className={cn(
            'truncate text-sm font-semibold',
            strip.state === 'none' ? 'text-ink-muted' : 'text-ink',
          )}
          data-focus-title
        >
          {strip.title}
        </span>
        <span
          className={cn(
            'truncate text-xs',
            asking ? 'text-state-needs-you' : idle ? 'text-ink-faint' : 'text-ink-muted',
          )}
          data-focus-detail
        >
          {strip.detail}
        </span>
      </span>
      {idle ? (
        <span className="shrink-0 font-keys text-xs/5 font-medium text-ink-faint">⇧⌘F</span>
      ) : (
        <span
          className={cn(
            'shrink-0 text-xs/5 font-medium',
            strip.state === 'over' ? 'text-state-needs-you' : 'text-ink',
          )}
          data-focus-time
        >
          {strip.time}
        </span>
      )}
    </>
  );
}

/**
 * The row at the top of the sidebar: what you are focusing on, at a glance.
 * With no focus it asks. While one runs, a click gives the few things you can
 * do to it. Once its time is up, a click asks what is next.
 */
export function FocusStrip() {
  const focus = useAppStore((state) => state.focus);
  const now = useAppStore((state) => state.now);
  const openDialog = useAppStore((state) => state.openDialog);

  const { current } = focus;
  const category = categoryOf(focus.categories, current?.categoryId);
  const strip = focusStrip(current, category?.name ?? null, now, focus.withoutSince);
  const colour = categoryColour(category?.colour);

  if (strip.state !== 'focusing' || current === null) {
    return (
      <button
        type="button"
        data-focus-strip={strip.state}
        onClick={() => void openFocus()}
        className={rowClass(strip)}
      >
        <Words strip={strip} colour={colour} />
      </button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger data-focus-strip={strip.state} className={rowClass(strip)}>
        <Words strip={strip} colour={colour} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-62">
        <DropdownMenuItem onClick={() => void finishFocusNow()}>Finish now</DropdownMenuItem>
        <DropdownMenuItem onClick={() => void addFocusMinutes()}>Add 10 minutes</DropdownMenuItem>
        <DropdownMenuItem onClick={() => openDialog({ kind: 'edit-focus', focusId: current.id })}>
          Edit…
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => void openFocus()}>
          Start another…
          <DropdownMenuShortcut className="font-keys">⇧⌘F</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={toggleFocusLog}>
          Focus log
          <DropdownMenuShortcut className="font-keys">⇧⌘L</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
