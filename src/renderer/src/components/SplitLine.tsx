import type { KeyboardEvent, PointerEvent, RefObject } from 'react';
import { fitShare, SHARE_STEP, shareAt } from '@shared/split.ts';
import type { SplitWay } from '@shared/split.ts';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/app-store.ts';
import { focusTerminal } from '@/terminal/terminal-registry.ts';

interface SplitLineProps {
  /** The space the two panes share */
  area: RefObject<HTMLElement | null>;
  way: SplitWay;
  /** The first pane's share, as it is drawn */
  share: number;
  /** How much room the panes have along the split, in points */
  room: number;
  /** The least the line may leave a pane of it */
  least: number;
}

/** Ends a drag: the line stays where it was dragged to, and typing goes on where it was. */
function letGo(): void {
  const { splitDrag, selectedId, setSplitShare } = useAppStore.getState();
  if (splitDrag === null) {
    return;
  }
  setSplitShare(splitDrag);
  if (selectedId) {
    focusTerminal(selectedId);
  }
}

/**
 * The line between two panes, as a handle: drag it to give one pane more room.
 * Double-click makes them even again, and the arrow keys move it a step.
 * Neither pane goes under its least.
 */
export function SplitLine({ area, way, share, room, least }: SplitLineProps) {
  const held = useAppStore((state) => state.splitDrag !== null);
  const setDrag = useAppStore((state) => state.setSplitDrag);
  const setShare = useAppStore((state) => state.setSplitShare);
  const beside = way === 'beside';

  const shareUnder = (event: PointerEvent<HTMLDivElement>): number => {
    const box = area.current?.getBoundingClientRect();
    if (!box) {
      return share;
    }
    const point = beside ? event.clientX - box.left : event.clientY - box.top;
    return fitShare(shareAt(point, room), room, least);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) {
      return;
    }
    // Without this the window takes the gesture for a drag of its own, of text.
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag(share);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      setDrag(shareUnder(event));
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const back = beside ? 'ArrowLeft' : 'ArrowUp';
    const on = beside ? 'ArrowRight' : 'ArrowDown';
    if (event.key === back || event.key === on) {
      event.preventDefault();
      setShare(fitShare(share + (event.key === on ? SHARE_STEP : -SHARE_STEP), room, least));
    }
  };

  return (
    <div
      role="separator"
      aria-orientation={beside ? 'vertical' : 'horizontal'}
      aria-label="Line between the panes"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)}
      tabIndex={0}
      data-split-line
      data-held={held ? 'true' : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onDragStart={(event) => event.preventDefault()}
      onDoubleClick={() => setShare(fitShare(0.5, room, least))}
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
