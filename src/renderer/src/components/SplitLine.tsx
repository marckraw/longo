import type { KeyboardEvent, PointerEvent, RefObject } from 'react';
import { evenShares, lineAt, movedLine, SHARE_STEP, SPLIT_LINE } from '@shared/split.ts';
import type { SplitWay } from '@shared/split.ts';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/app-store.ts';
import { focusTerminal } from '@/terminal/terminal-registry.ts';

interface SplitLineProps {
  /** What holds the things this line lies between: the space of all the panes, or one side */
  list: RefObject<HTMLElement | null>;
  /** Which way those things lie */
  way: SplitWay;
  /** The side whose panes they are, or null for a line between two sides */
  side: number | null;
  /** The line after the thing with this number */
  index: number;
  /** The shares of all the things in the list, as they are drawn */
  shares: ReadonlyArray<number>;
  /** How much room the list has along its way, in points */
  room: number;
  /** The least the line may leave one of them */
  least: number;
}

/** Ends a drag: the line stays where it was dragged to, and typing goes on where it was. */
function letGo(): void {
  const { splitDrag, selectedId, setSplitShares } = useAppStore.getState();
  if (splitDrag === null) {
    return;
  }
  setSplitShares(splitDrag.side, splitDrag.shares);
  if (selectedId) {
    focusTerminal(selectedId);
  }
}

/**
 * The line between two panes, or two sides, as a handle: drag it to give one
 * more room. Only the two it lies between change. Double-click makes all on
 * its line even again, and the arrow keys move it a step. Nothing goes under
 * its least.
 */
export function SplitLine({ list, way, side, index, shares, room, least }: SplitLineProps) {
  const held = useAppStore(
    (state) => state.splitDrag?.side === side && state.splitDrag.index === index,
  );
  const setDrag = useAppStore((state) => state.setSplitDrag);
  const setShares = useAppStore((state) => state.setSplitShares);
  const beside = way === 'beside';

  const sharesUnder = (event: PointerEvent<HTMLDivElement>): Array<number> => {
    const box = list.current?.getBoundingClientRect();
    if (!box) {
      return [...shares];
    }
    const point = beside ? event.clientX - box.left : event.clientY - box.top;
    return movedLine(shares, index, point, room, least);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) {
      return;
    }
    // Without this the window takes the gesture for a drag of its own, of text.
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ side, index, shares });
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      setDrag({ side, index, shares: sharesUnder(event) });
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const back = beside ? 'ArrowLeft' : 'ArrowUp';
    const on = beside ? 'ArrowRight' : 'ArrowDown';
    if (event.key === back || event.key === on) {
      event.preventDefault();
      const step = SHARE_STEP * (room - (shares.length - 1) * SPLIT_LINE);
      const point = lineAt(shares, index, room) + (event.key === on ? step : -step);
      setShares(side, movedLine(shares, index, point, room, least));
    }
  };

  return (
    <div
      role="separator"
      aria-orientation={beside ? 'vertical' : 'horizontal'}
      aria-label="Line between the panes"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round((lineAt(shares, index, room) / Math.max(room, 1)) * 100)}
      tabIndex={0}
      data-split-line={side === null ? 'sides' : 'panes'}
      data-held={held ? 'true' : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onDragStart={(event) => event.preventDefault()}
      onDoubleClick={() => setShares(side, evenShares(shares.length))}
      onKeyDown={onKeyDown}
      className={cn(
        'group relative z-10 shrink-0 touch-none bg-line outline-none select-none no-drag',
        beside ? 'w-px cursor-col-resize' : 'h-px cursor-row-resize',
      )}
    >
      {/* The line is one point; what takes the pointer reaches four points each side of it. */}
      <div
        className={cn(
          'absolute no-drag',
          beside ? 'inset-y-0 -left-1 w-2' : 'inset-x-0 -top-1 h-2',
        )}
      />
      <div
        className={cn(
          // Two points in the focus colour, over the line itself.
          'pointer-events-none absolute bg-focus opacity-0 transition-opacity duration-100',
          beside ? 'inset-y-0 left-0 w-0.5' : 'inset-x-0 top-0 h-0.5',
          'group-hover:opacity-100 group-hover:[transition-delay:150ms] group-focus-visible:opacity-100 group-data-held:opacity-100 group-data-held:[transition-delay:0ms]',
        )}
      />
    </div>
  );
}
