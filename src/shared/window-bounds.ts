// Where the window opens: where you left it, if that place can still be seen.

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

/** How much of the window's top has to be on a screen for it to be caught and moved. */
const REACHABLE = { width: 120, height: 40 };

function overlap(a: Bounds, b: Bounds): Size {
  return {
    width: Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x),
    height: Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y),
  };
}

/**
 * The place and size to open the window at, or null to let the system place
 * it at its usual size. A saved place is used only if enough of the window's
 * top would be on one of the screens: a screen that was unplugged takes its
 * windows' places with it. The window is never smaller than `smallest`.
 */
export function fitWindowBounds(
  saved: Bounds | null,
  screens: ReadonlyArray<Bounds>,
  smallest: Size,
): Bounds | null {
  if (saved === null || ![saved.x, saved.y, saved.width, saved.height].every(Number.isFinite)) {
    return null;
  }
  const fitted: Bounds = {
    x: Math.round(saved.x),
    y: Math.round(saved.y),
    width: Math.max(smallest.width, Math.round(saved.width)),
    height: Math.max(smallest.height, Math.round(saved.height)),
  };
  // The strip along the top is what a hand takes hold of.
  const top: Bounds = { ...fitted, height: REACHABLE.height };
  const reachable = screens.some((screen) => {
    const shared = overlap(top, screen);
    return shared.width >= REACHABLE.width && shared.height >= REACHABLE.height;
  });
  return reachable ? fitted : null;
}
