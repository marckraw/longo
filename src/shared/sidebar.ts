// How wide the sidebar may be. The numbers are the ones in the designs.

export const SIDEBAR = {
  /** Narrow enough to leave the terminal most of a small window, wide enough to read a name */
  narrowest: 220,
  /** The width it has until you change it */
  usual: 304,
  widest: 480,
  /** How far one press of an arrow key moves the edge */
  step: 16,
} as const;

/** A width the sidebar can have: a whole number between the narrowest and the widest. */
export function fitSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) {
    return SIDEBAR.usual;
  }
  return Math.min(SIDEBAR.widest, Math.max(SIDEBAR.narrowest, Math.round(width)));
}
