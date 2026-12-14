// The notification macOS shows when a focus's time runs out. It is shown
// whether or not the app is in front: you asked to be told. Clicking it brings
// the window forward on the question of what is next.

import { Notification } from 'electron';
import { endNoticeWords } from '@shared/focus.ts';
import type { Focus } from '@shared/focus.ts';
import type { FocusNotices } from '@shared/ipc.ts';
import { log } from './logger.ts';

export interface FocusNoticeParts {
  /** Brings the window forward and asks what is next */
  answer: () => void;
  /** A QA run shows nothing on this Mac. It keeps what it would have shown. */
  quiet: boolean;
}

export interface FocusNoticeCentre {
  /** Says that this focus's time is up */
  show: (focus: Focus) => void;
  /** Takes back a notification that is still up: the question has been answered */
  clear: () => void;
  shown: () => FocusNotices;
  click: () => void;
}

export function createFocusNotices(parts: FocusNoticeParts): FocusNoticeCentre {
  const record: FocusNotices = [];
  let open: Notification | null = null;

  const clear = (): void => {
    open?.close();
    open = null;
  };

  return {
    show: (focus) => {
      const words = endNoticeWords(focus);
      record.push(words);
      if (parts.quiet || !Notification.isSupported()) {
        return;
      }
      clear();
      const notification = new Notification({ ...words, silent: false });
      notification.on('click', parts.answer);
      notification.on('close', () => {
        if (open === notification) {
          open = null;
        }
      });
      notification.on('failed', (_event, error) =>
        log.warn('Could not show that a focus ended', error),
      );
      open = notification;
      notification.show();
    },
    clear,
    shown: () => record,
    click: () => {
      clear();
      parts.answer();
    },
  };
}
