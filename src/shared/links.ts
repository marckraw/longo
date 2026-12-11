// What the app does with a link in a terminal: which ones a click may open,
// how an address is shown, and which of the apps macOS names are browsers
// worth offering. Pure, so each rule has a test.

/** The longest address the app will pass on. Longer than any real one. */
export const LINK_MAX = 4096;

/** The kinds of address a click opens: web pages and mail. Nothing that starts another app or reads a file. */
const OPENABLE = new Set(['http:', 'https:', 'mailto:']);

/**
 * True if a click may open this address. A program can link its output to
 * anything, so only web and mail addresses are passed to macOS to open.
 */
export function canOpenLink(address: string): boolean {
  if (address.length === 0 || address.length > LINK_MAX) {
    return false;
  }
  try {
    return OPENABLE.has(new URL(address).protocol);
  } catch {
    return false;
  }
}

/** A point or a box in the window, in points from its top left. */
export interface Point {
  x: number;
  y: number;
}
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** How near the foot of the pane the pointer has to be for the address to move out of its way. */
const FOOT = 72;

/**
 * Which corner of the pane's foot shows where a link goes: the left, unless
 * the pointer is down there itself, on a link the address would cover.
 */
export function addressSide(pointer: Point, pane: Box): 'left' | 'right' {
  const atTheFoot = pointer.y > pane.top + pane.height - FOOT;
  const onTheLeft = pointer.x < pane.left + pane.width / 2;
  return atTheFoot && onTheLeft ? 'right' : 'left';
}

/** An address as a menu shows it: without "https://", which says nothing. */
export function shortAddress(address: string): string {
  return address.replace(/^https:\/\//, '');
}

/** A browser on this Mac that a link can be opened with. */
export interface Browser {
  /** Its name, as Finder shows it: "Safari" */
  name: string;
  /** Where the app is */
  path: string;
  /** True for the one macOS opens links with */
  isDefault: boolean;
}

/** The name of an app from where it is: "/Applications/Brave Browser.app" is "Brave Browser". */
export function appName(path: string): string {
  const [last = ''] = path
    .split('/')
    .filter((part) => part !== '')
    .slice(-1);
  return last.replace(/\.app$/, '');
}

/**
 * The browsers to offer, from the apps macOS says open web addresses. Copies
 * that sit in a cache folder (an updater's download, a test runner's browser)
 * are left out, a name is listed once, and the default comes first.
 */
export function browsersToOffer(
  apps: ReadonlyArray<string>,
  defaultApp: string | null,
): Array<Browser> {
  const offered = new Map<string, Browser>();
  const candidates = defaultApp === null ? apps : [defaultApp, ...apps];
  for (const path of candidates) {
    const name = appName(path);
    const cached = path.includes('/Caches/') || path.includes('/DerivedData/');
    if (!path.endsWith('.app') || name === '' || cached || offered.has(name)) {
      continue;
    }
    offered.set(name, { name, path, isDefault: path === defaultApp });
  }
  return [...offered.values()];
}
