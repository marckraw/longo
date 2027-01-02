// The focus in the menu bar, so that what you said you are on stays in sight
// while another app is in front. It is there only while a focus runs or is over
// its time. Clicking it brings the window forward.

import { nativeImage, Tray } from 'electron';
import type { NativeImage } from 'electron';
import type { MenuBarFocus } from '@shared/focus.ts';
import { log } from './logger.ts';
import { MARK_STEPS, markPixels } from './menu-bar-mark.ts';

/** The mark's size in points, and how many pixels it has for each. */
const SIZE = 16;
const SCALE = 2;
/** Lets macOS keep the place you dragged it to. Any fixed id will do. */
const PLACE_ID = '0d1f4f0a-6c0b-4c59-9a57-3f6f1b8f2d26';

function mark(steps: number, over: boolean): NativeImage {
  const pixels = SIZE * SCALE;
  const image = nativeImage.createFromBitmap(
    Buffer.from(markPixels(pixels, over ? 'full' : steps / MARK_STEPS)),
    { width: pixels, height: pixels, scaleFactor: SCALE },
  );
  // macOS draws it in the menu bar's own colour, light or dark.
  image.setTemplateImage(true);
  return image;
}

export interface FocusMenuBarParts {
  /** `over` says whether the focus is over its time */
  onClick: (over: boolean) => void;
  /** A QA run puts nothing in this Mac's menu bar. It keeps what it would have said. */
  quiet: boolean;
}

export interface FocusMenuBar {
  /** Says this focus, or takes it out of the menu bar with null. Costs nothing if it says so already. */
  show: (focus: MenuBarFocus | null) => void;
  /** What it says now, or null when it is not there */
  title: () => string | null;
  click: () => void;
}

export function createFocusMenuBar(parts: FocusMenuBarParts): FocusMenuBar {
  let tray: Tray | null = null;
  let shown: MenuBarFocus | null = null;
  let drawn = '';

  const click = (): void => {
    if (shown !== null) {
      parts.onClick(shown.over);
    }
  };

  const draw = (focus: MenuBarFocus | null): void => {
    if (focus === null) {
      tray?.destroy();
      tray = null;
      return;
    }
    const image = mark(Math.ceil(focus.left * MARK_STEPS), focus.over);
    if (tray === null) {
      tray = new Tray(image, PLACE_ID);
      tray.on('click', click);
      tray.on('right-click', click);
    } else {
      tray.setImage(image);
    }
    tray.setTitle(focus.title, { fontType: 'monospacedDigit' });
    tray.setToolTip(focus.name);
  };

  return {
    show: (focus) => {
      shown = focus;
      const look =
        focus === null
          ? ''
          : JSON.stringify([focus.title, focus.name, Math.ceil(focus.left * MARK_STEPS)]);
      if (look === drawn) {
        return;
      }
      drawn = look;
      if (parts.quiet) {
        return;
      }
      try {
        draw(focus);
      } catch (error) {
        log.warn('Could not show the focus in the menu bar', error);
      }
    },
    title: () => shown?.title ?? null,
    click,
  };
}
