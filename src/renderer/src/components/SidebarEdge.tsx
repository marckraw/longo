import { useRef } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { fitSidebarWidth, SIDEBAR } from '@shared/sidebar.ts';
import { setSidebarWidth } from '@/lib/actions.ts';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/app-store.ts';
import { focusTerminal } from '@/terminal/terminal-registry.ts';

/** How far the handle reaches each side of the sidebar's edge. */
const REACH = 4;

/** Ends a drag: the sidebar keeps the width it was dragged to, and typing goes on where it was. */
function letGo(): void {
  const { sidebarDrag, selectedId } = useAppStore.getState();
  if (sidebarDrag === null) {
    return;
  }
  void setSidebarWidth(sidebarDrag);
  if (selectedId) {
    focusTerminal(selectedId);
  }
}

/**
 * The sidebar's right edge, as a handle: drag it to change the sidebar's width.
 * Double-click puts the width back, and the arrow keys move it a step.
 */
export function SidebarEdge() {
  const kept = useAppStore((state) => state.settings.sidebarWidth);
  const dragged = useAppStore((state) => state.sidebarDrag);
  const setDrag = useAppStore((state) => state.setSidebarDrag);
  /** How far from the edge the pointer took hold, so the edge does not jump to it. */
  const hold = useRef(0);
  const width = dragged ?? kept;

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) {
      return;
    }
    // Without this the window takes the gesture for a drag of its own, of text
    // or of a row, and takes the pointer away a few points in.
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    hold.current = width - event.clientX;
    setDrag(width);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      setDrag(fitSidebarWidth(event.clientX + hold.current));
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      void setSidebarWidth(kept + (event.key === 'ArrowRight' ? SIDEBAR.step : -SIDEBAR.step));
    }
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Sidebar width"
      aria-valuemin={SIDEBAR.narrowest}
      aria-valuemax={SIDEBAR.widest}
      aria-valuenow={width}
      tabIndex={0}
      data-sidebar-edge
      data-held={dragged === null ? undefined : 'true'}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onDragStart={(event) => event.preventDefault()}
      onDoubleClick={() => void setSidebarWidth(SIDEBAR.usual)}
      onKeyDown={onKeyDown}
      // Over the top of the window too, where everything else drags the window.
      className="group absolute inset-y-0 z-10 w-2 cursor-col-resize touch-none outline-none select-none no-drag"
      style={{ left: width - REACH }}
    >
      <div
        className={cn(
          // Two points wide, over the sidebar's own one-point line.
          'absolute inset-y-0 left-0.75 w-0.5 bg-focus opacity-0 transition-opacity duration-100',
          'group-hover:opacity-100 group-hover:[transition-delay:150ms] group-focus-visible:opacity-100 group-data-held:opacity-100 group-data-held:[transition-delay:0ms]',
        )}
      />
    </div>
  );
}
